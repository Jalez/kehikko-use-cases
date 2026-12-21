Feature: Reading a project's scenarios
  Background:
    Given the project has login and billing scenarios and a broken file

  @UC-USE-CASES-1
  Scenario Outline: Ask for one space
    When the agent asks for "<space>"
    Then the answer includes "<mine>" and excludes "<other>"

    Examples:
      | space   | mine          | other         |
      | login   | Sign in       | Pay a bill    |
      | billing | Pay a bill    | Sign in       |

  @UC-USE-CASES-2
  Scenario: A malformed feature does not hide the rest
    When I open the project
    Then both features are listed and the broken file is reported separately
