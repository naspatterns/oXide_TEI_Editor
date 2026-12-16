<?xml version="1.0" encoding="UTF-8"?>
<schema xmlns="http://purl.oclc.org/dsdl/schematron">
  <pattern>
    <rule abstract="true" id="titled">
      <assert test="@title">A <name/> needs a title.</assert>
    </rule>
    <rule context="chapter">
      <extends rule="titled"/>
      <assert test="@n">A chapter needs @n.</assert>
    </rule>
    <rule context="appendix">
      <extends rule="titled"/>
    </rule>
  </pattern>
</schema>
